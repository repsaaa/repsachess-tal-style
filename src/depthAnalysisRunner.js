import { Chess } from "chess.js";
import {
  canonicalPositionId,
  isCandidateSafe,
  isSecondMoveWithinThreshold,
  isCompleteMultiPvSnapshot,
  isOrderedMultiPvPrefix,
  isValidStockfishLine,
  positionAfterUci
} from "./core.js";

export const ANALYSIS_DEPTH_BOUNDARIES = Object.freeze([2, 4, 6, 8, 10]);
const ENGINE_VERSION = "Stockfish 19 Full";

function identity(line) {
  return line && `${line.multipv}\u0000${line.uci}\u0000${line.pv}`;
}

function exactFenLine(line, fen) {
  return line?.fen == null || line.fen === fen;
}

function validSnapshot(lines, expected, fen, depth) {
  if (!Array.isArray(lines) || lines.length !== expected || !expected ||
      lines.some((line) => line.depth !== depth || !exactFenLine(line, fen))) return false;
  const positionId = canonicalPositionId(fen);
  return isCompleteMultiPvSnapshot(lines, expected, positionId, fen) && isOrderedMultiPvPrefix(lines);
}

function validScoreLine(line, fen, depth) {
  return Boolean(line && line.multipv === 1 && line.depth === depth && exactFenLine(line, fen) &&
    isValidStockfishLine(fen, line, canonicalPositionId(fen)));
}

/** Child search scores are from the opponent-to-move perspective. Convert once
 * to the root mover's perspective before ranking and threshold checks. */
export function rootMoverScoreFromChild(line) {
  if (!line) return null;
  const hasCp = typeof line.cp === "number" || (typeof line.cp === "string" && line.cp.trim() !== "");
  if (line.mate == null ? (!hasCp || !Number.isFinite(Number(line.cp)))
    : (line.cp != null || !Number.isInteger(Number(line.mate)))) return null;
  return {
    cp: line.cp == null ? null : -Number(line.cp),
    mate: line.mate == null ? null : -Number(line.mate),
    wdl: Array.isArray(line.wdl) && line.wdl.length === 3
      ? [Number(line.wdl[2]), Number(line.wdl[1]), Number(line.wdl[0])]
      : null,
    bound: line.bound ?? null
  };
}

function mateRank(score) {
  const mate = Number(score.mate);
  return mate > 0 ? 100000 - mate : mate < 0 ? -100000 - mate : 0;
}

function expectedScore(score) {
  if (!Array.isArray(score?.wdl) || score.wdl.length !== 3) return null;
  const values = score.wdl.map(Number);
  const total = values.reduce((sum, value) => sum + value, 0);
  if (values.some((value) => !Number.isFinite(value) || value < 0) || total <= 0) return null;
  return (values[0] + values[1] / 2) / total;
}

function compareRootMoverScores(a, b) {
  const left = a.comparisonScore;
  const right = b.comparisonScore;
  const leftMate = left.mate != null;
  const rightMate = right.mate != null;
  if (!leftMate && !rightMate) return Number(right.cp) - Number(left.cp);
  if (leftMate && rightMate) return mateRank(right) - mateRank(left);
  const leftWdl = expectedScore(left);
  const rightWdl = expectedScore(right);
  if (leftWdl == null || rightWdl == null) return null;
  return rightWdl - leftWdl;
}

/** Rank the checked root-MultiPV candidate pool using the same child-FEN
 * evaluations displayed on cards. This is a ranking among checked candidates,
 * not a proof over all legal moves. */
export function rankEvaluatedCandidates(candidates, maxLoss = 50) {
  const evaluated = (candidates || []).map((candidate) => {
    const line = candidate?.afterMoveEvaluation?.line;
    const comparisonScore = rootMoverScoreFromChild(line);
    return comparisonScore ? { ...candidate, comparisonScore } : null;
  }).filter(Boolean);
  if (!evaluated.length) return { rankedCandidates: [], best: null, second: null, creative: null, comparable: true };
  let comparable = true;
  for (let i = 0; i < evaluated.length && comparable; i += 1) {
    for (let j = i + 1; j < evaluated.length; j += 1) {
      if (compareRootMoverScores(evaluated[i], evaluated[j]) === null) { comparable = false; break; }
    }
  }
  if (!comparable) return { rankedCandidates: [], best: null, second: null, creative: null, comparable: false };
  const rankedCandidates = evaluated.slice().sort((a, b) => compareRootMoverScores(a, b));
  const best = rankedCandidates[0] || null;
  const candidateSecond = rankedCandidates[1] || null;
  const second = candidateSecond && isSecondMoveWithinThreshold(best.comparisonScore, candidateSecond.comparisonScore, maxLoss)
    ? candidateSecond : null;
  const creative = best ? rankedCandidates.slice(2)
    .filter((candidate) => isCandidateSafe(best.comparisonScore, candidate.comparisonScore, maxLoss))
    .at(-1) || null : null;
  return { rankedCandidates, best, second, creative, comparable: true };
}

/**
 * Serializes root MultiPV searches and post-move child-position searches on one UCI engine.
 * The runner owns the engine while active; no request is issued until the preceding request
 * has called onComplete.
 */
export class ProgressiveAnalysisRunner {
  constructor({ engine, evaluationCache = null, makeSnapshot = null, selectCandidates = () => null, onStage = () => {}, onFinal = () => {}, onError = () => {}, onTimeout = () => {}, onIncomplete = () => {} } = {}) {
    if (!engine || typeof engine.requestAnalysis !== "function") throw new TypeError("A UciEngine instance is required.");
    this.engine = engine;
    this.evaluationCache = evaluationCache || new Map();
    this.makeSnapshot = makeSnapshot;
    this.selectCandidates = selectCandidates;
    this.onStage = onStage;
    this.onFinal = onFinal;
    this.onError = onError;
    this.onTimeout = onTimeout;
    this.onIncomplete = onIncomplete;
    this.generation = 0;
    this.active = null;
  }

  start({ fen, multipv, analysisId, configKey, isCurrent = () => true } = {}) {
    this.cancel();
    const token = { generation: ++this.generation, fen, analysisId, configKey, isCurrent, cancelled: false, lastPublished: null };
    this.active = token;
    let game;
    try { game = new Chess(fen); } catch (error) {
      this.fail(token, error?.message || "Invalid root FEN.");
      return token.generation;
    }
    token.fen = game.fen();
    token.positionId = canonicalPositionId(token.fen);
    token.expectedPvs = Math.max(1, Math.min(Math.floor(Number(multipv) || 1), game.moves().length || 1));
    token.stageIndex = 0;
    this.runRootStage(token);
    return token.generation;
  }

  cancel() {
    const token = this.active;
    if (!token) return false;
    token.cancelled = true;
    this.active = null;
    this.generation += 1;
    this.engine.stop?.();
    return true;
  }

  isLive(token) {
    if (!token || token.cancelled || this.active !== token) return false;
    let current = false;
    try { current = token.isCurrent() !== false; } catch { current = false; }
    if (!current) {
      token.cancelled = true;
      this.active = null;
      this.generation += 1;
      this.engine.stop?.();
      return false;
    }
    return true;
  }

  fail(token, message) {
    if (!this.isLive(token)) return;
    this.active = null;
    this.engine.stop?.();
    this.onError(message);
  }

  runRootStage(token) {
    if (!this.isLive(token)) return;
    const depth = ANALYSIS_DEPTH_BOUNDARIES[token.stageIndex];
    this.engine.requestAnalysis({
      fen: token.fen,
      multipv: token.expectedPvs,
      depth,
      onComplete: (lines, details = {}) => {
        if (!this.isLive(token)) return;
        if (details.partial || !validSnapshot(lines, token.expectedPvs, token.fen, depth)) {
          const final = token.stageIndex === ANALYSIS_DEPTH_BOUNDARIES.length - 1;
          this.onIncomplete({ depth, final, previous: token.lastPublished, analysisId: token.analysisId });
          if (final) this.active = null;
          else {
            token.stageIndex += 1;
            this.runRootStage(token);
          }
          return;
        }
        this.prepareStage(token, depth, lines, token.stageIndex === ANALYSIS_DEPTH_BOUNDARIES.length - 1);
      },
      onError: (message) => this.fail(token, message || "Stockfish root search failed."),
      onTimeout: (message) => {
        if (!this.isLive(token)) return;
        this.active = null;
        this.onTimeout(message || "Stockfish root search timed out.", { phase: "root", depth });
      }
    });
  }

  prepareStage(token, depth, rootLines, final) {
    if (!this.isLive(token)) return;
    let projected;
    try {
      projected = this.makeSnapshot ? this.makeSnapshot(rootLines, depth) : {
        fen: token.fen,
        positionId: token.positionId,
        analysisId: token.analysisId,
        configKey: token.configKey,
        objectiveDepth: depth,
        candidates: rootLines,
        best: rootLines[0] || null,
        second: rootLines[1] || null,
        creative: rootLines[2] || null
      };
    } catch (error) {
      this.fail(token, error?.message || `Could not build the analysis projection at depth ${depth}.`);
      return;
    }
    if (!projected || !Array.isArray(projected.candidates)) {
      this.fail(token, `No valid analysis projection is available at depth ${depth}.`);
      return;
    }
    const rootByIdentity = new Map(rootLines.map((line) => [identity(line), line]));
    const rootSnapshot = {
      ...projected,
      source: "stockfish",
      fen: token.fen,
      positionId: token.positionId,
      analysisId: token.analysisId,
      configKey: token.configKey,
      objectiveDepth: depth,
      candidates: projected.candidates.map((line) => {
        const source = rootByIdentity.get(identity(line));
        return source ? { ...source, afterMoveEvaluation: null, afterMoveStatus: "pending" } : null;
      }).filter(Boolean)
    };
    const byIdentity = new Map(rootSnapshot.candidates.map((line) => [identity(line), line]));
    const requested = this.selectCandidates(projected);
    const selectedCandidates = Array.isArray(requested) ? requested
      : Array.isArray(requested?.candidates) ? requested.candidates : null;
    const candidates = (selectedCandidates || [projected.best, projected.second, projected.creative])
      .filter(Boolean).map((line) => byIdentity.get(identity(line))).filter(Boolean);
    const uniqueUci = new Set();
    const queue = [];
    for (const candidate of candidates) {
      if (uniqueUci.has(candidate.uci)) continue;
      uniqueUci.add(candidate.uci);
      queue.push(candidate);
    }
    const maxLoss = Number.isFinite(Number(requested?.maxLoss)) ? Number(requested.maxLoss) : 50;
    const finish = () => {
      if (!this.isLive(token)) return;
      const ranked = rankEvaluatedCandidates(rootSnapshot.candidates, maxLoss);
      const rankedById = new Map(ranked.rankedCandidates.map((line) => [identity(line), line]));
      const candidatesWithScores = rootSnapshot.candidates.map((line) => {
        const evaluated = rankedById.get(identity(line));
        return Object.freeze(evaluated || line);
      });
      const byId = new Map(candidatesWithScores.map((line) => [identity(line), line]));
      const snapshot = Object.freeze({
        ...rootSnapshot,
        candidates: Object.freeze(candidatesWithScores),
        objectiveBest: projected.best || rootSnapshot.candidates[0] || null,
        best: ranked.best ? byId.get(identity(ranked.best)) || null : null,
        second: ranked.second ? byId.get(identity(ranked.second)) || null : null,
        creative: ranked.creative ? byId.get(identity(ranked.creative)) || null : null,
        rankedCandidates: Object.freeze(ranked.rankedCandidates.map((line) => byId.get(identity(line))).filter(Boolean)),
        rankingBasis: "post-move-stockfish",
        rankingComplete: candidates.length === rootSnapshot.candidates.length && ranked.rankedCandidates.length === rootSnapshot.candidates.length,
        rankingComparable: ranked.comparable,
        rankingCount: ranked.rankedCandidates.length,
        rankingPoolSize: rootSnapshot.candidates.length
      });
      const payload = Object.freeze({ snapshot, depth, final, rootLines: Object.freeze(rootLines.slice()), analysisId: token.analysisId, configKey: token.configKey });
      token.lastPublished = snapshot;
      if (final) {
        this.active = null;
        this.onStage(payload);
        this.onFinal(payload);
      } else {
        this.onStage(payload);
        token.stageIndex += 1;
        this.runRootStage(token);
      }
    };

    let index = 0;
    const runNextChild = () => {
      if (!this.isLive(token)) return;
      if (index >= queue.length) { finish(); return; }
      const candidate = queue[index++];
      let resultingFen;
      try { resultingFen = positionAfterUci(token.fen, candidate.uci); }
      catch { candidate.afterMoveEvaluation = null; candidate.afterMoveStatus = "unavailable"; runNextChild(); return; }
      const resultingPositionId = canonicalPositionId(resultingFen);
      const cacheKey = JSON.stringify([resultingFen, ENGINE_VERSION, token.configKey, depth]);
      const cachedLine = this.evaluationCache.get(cacheKey);
      if (cachedLine && validScoreLine(cachedLine, resultingFen, depth)) {
        candidate.afterMoveEvaluation = this.childEvaluation(token, rootLines, candidate, resultingFen, resultingPositionId, depth, cachedLine);
        candidate.afterMoveStatus = "ready";
        runNextChild();
        return;
      }
      let completed = false;
      this.engine.requestAnalysis({
        fen: resultingFen,
        multipv: 1,
        depth,
        onComplete: (lines, details = {}) => {
          if (!this.isLive(token) || completed) return;
          completed = true;
          const line = !details.partial && Array.isArray(lines) && lines.length === 1 &&
            (lines[0].analysisId == null || lines[0].analysisId === token.analysisId) &&
            validScoreLine(lines[0], resultingFen, depth) ? lines[0] : null;
          if (line) {
            const identifiedLine = Object.freeze({ ...line, fen: resultingFen, positionId: resultingPositionId, analysisId: token.analysisId });
            this.evaluationCache.set(cacheKey, identifiedLine);
            while (this.evaluationCache.size > 256) this.evaluationCache.delete(this.evaluationCache.keys().next().value);
            candidate.afterMoveEvaluation = this.childEvaluation(token, rootLines, candidate, resultingFen, resultingPositionId, depth, identifiedLine);
            candidate.afterMoveStatus = "ready";
          } else {
            candidate.afterMoveEvaluation = null;
            candidate.afterMoveStatus = "unavailable";
          }
          runNextChild();
        },
        onError: (message) => {
          if (!this.isLive(token) || completed) return;
          completed = true;
          candidate.afterMoveEvaluation = null;
          candidate.afterMoveStatus = "unavailable";
          this.onIncomplete({ phase: "child", depth, uci: candidate.uci, message: message || "Child score unavailable." });
          runNextChild();
        },
        onTimeout: (message) => {
          if (!this.isLive(token) || completed) return;
          completed = true;
          candidate.afterMoveEvaluation = null;
          candidate.afterMoveStatus = "unavailable";
          this.onIncomplete({ phase: "child", depth, uci: candidate.uci, message: message || "Child score timed out." });
          runNextChild();
        }
      });
    };
    runNextChild();
  }

  childEvaluation(token, rootLines, candidate, resultingFen, resultingPositionId, depth, line) {
    return Object.freeze({
      sourceFen: token.fen,
      sourcePositionId: token.positionId,
      rootAnalysisId: token.analysisId,
      rootDepth: depth,
      rootGeneration: rootLines[0].snapshotGeneration ?? null,
      uci: candidate.uci,
      resultingFen,
      resultingPositionId,
      engineVersion: ENGINE_VERSION,
      configKey: token.configKey,
      depth,
      line
    });
  }
}
