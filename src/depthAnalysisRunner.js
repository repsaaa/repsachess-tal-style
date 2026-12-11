import { Chess } from "chess.js";
import { ANALYSIS_DEPTH_BOUNDARIES, ANALYSIS_RECOMMENDATION_COUNT } from "./analysisConfig.js";
import {
  canonicalPositionId,
  isCompleteMultiPvSnapshot,
  isOrderedMultiPvPrefix,
  isValidStockfishLine,
  positionAfterUci,
  getTerminalPositionOutcome
} from "./core.js";

export { ANALYSIS_DEPTH_BOUNDARIES } from "./analysisConfig.js";
export const ANALYSIS_SEQUENCE_TIMEOUT_MS = 10 * 60 * 1000;
export const MAX_RECOMMENDATION_LOSS_CP = 50;
const ENGINE_VERSION = "Stockfish 19 Full";

function identity(line) {
  return line && `${line.multipv}\u0000${line.uci}\u0000${line.pv}`;
}

function exactFenLine(line, fen) {
  return line?.fen == null || line.fen === fen;
}

function validSnapshot(lines, expected, fen, depth) {
  if (!Array.isArray(lines) || lines.length !== expected || !expected ||
      lines.some((line) => line.depth !== depth || !exactFenLine(line, fen)) ||
      new Set(lines.map((line) => line.uci)).size !== lines.length) return false;
  const positionId = canonicalPositionId(fen);
  return isCompleteMultiPvSnapshot(lines, expected, positionId, fen) && isOrderedMultiPvPrefix(lines);
}

function validScoreLine(line, fen, depth) {
  return Boolean(line && line.multipv === 1 && line.depth === depth && exactFenLine(line, fen) &&
    isValidStockfishLine(fen, line, canonicalPositionId(fen)));
}

/** Child search scores are from the opponent-to-move perspective. Convert once
 * to the root mover's perspective before ranking. */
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
    bound: line.bound ?? null,
    outcome: line.mate == null ? null : Number(line.mate) === 0 ? "win" : Number(line.mate) > 0 ? "loss" : "win",
    mateDistance: line.mate == null ? null : Math.abs(Number(line.mate))
  };
}

function evaluationScore(candidate) {
  const evaluation = candidate?.afterMoveEvaluation;
  if (evaluation?.terminalOutcome) {
    const outcome = evaluation.terminalOutcome.type === "checkmate"
      ? (evaluation.terminalOutcome.winner === evaluation.moverColor ? "win" : "loss")
      : "draw";
    return { cp: null, mate: null, wdl: null, bound: null, outcome, terminal: true, mateDistance: 0 };
  }
  return rootMoverScoreFromChild(evaluation?.line);
}

function scoreClass(score) {
  if (score?.outcome === "win") return 3;
  if (score?.outcome === "loss") return 1;
  if (score?.outcome === "draw") return 2;
  if (score?.mate != null && score.mate > 0) return 3;
  if (score?.mate != null && score.mate < 0) return 1;
  return 2; // cp and a proven draw share an ordering axis, with a draw at 0 cp.
}

/** Strict, transitive ordering in the root mover's perspective. Forced mates
 * are ordered by outcome and mate distance, never by potentially tied WDL. */
export function compareRootMoverScores(a, b) {
  const left = a.comparisonScore;
  const right = b.comparisonScore;
  const leftClass = scoreClass(left);
  const rightClass = scoreClass(right);
  if (leftClass !== rightClass) return rightClass - leftClass;
  if (leftClass === 3) return Number(left.mateDistance ?? Math.abs(left.mate)) - Number(right.mateDistance ?? Math.abs(right.mate));
  if (leftClass === 1) return Number(right.mateDistance ?? Math.abs(right.mate)) - Number(left.mateDistance ?? Math.abs(left.mate));
  const leftCp = left.outcome === "draw" ? 0 : Number(left.cp);
  const rightCp = right.outcome === "draw" ? 0 : Number(right.cp);
  return rightCp - leftCp;
}

/** Rank the checked root-MultiPV candidate pool using the same child-FEN
 * evaluations displayed on cards. `multipv` remains the root search rank;
 * `recommendationRank` identifies the final child-score order. This is a
 * ranking among checked candidates, not a proof over all legal moves. */
export function rankEvaluatedCandidates(candidates) {
  const evaluated = (candidates || []).map((candidate) => {
    const comparisonScore = evaluationScore(candidate);
    return comparisonScore ? { ...candidate, comparisonScore } : null;
  }).filter(Boolean);
  if (!evaluated.length) return { rankedCandidates: [], comparable: true };
  let comparable = true;
  for (let i = 0; i < evaluated.length && comparable; i += 1) {
    for (let j = i + 1; j < evaluated.length; j += 1) {
      if (compareRootMoverScores(evaluated[i], evaluated[j]) === null) { comparable = false; break; }
    }
  }
  if (!comparable) return { rankedCandidates: [], comparable: false };
  const rankedCandidates = evaluated.slice().sort((a, b) => compareRootMoverScores(a, b) ||
    (Number(a.multipv) - Number(b.multipv)) || String(a.uci).localeCompare(String(b.uci)));
  const rankedRecommendations = rankedCandidates.map((candidate, index) => Object.freeze({
    ...candidate,
    rootMultiPvRank: candidate.multipv,
    recommendationRank: index + 1
  }));
  return { rankedCandidates: rankedRecommendations, comparable: true };
}

/** Keep the best post-move Stockfish result, then only candidates that are
 * within 50 cp of it at the same completed root/child depth. Child cp values
 * are normalized once to White's perspective before applying the mover-aware
 * loss formula. Mate and terminal outcomes stay categorical; they are never
 * converted into synthetic centipawns. */
export function filterCandidatesByEvaluationLoss(candidates, moverColor, maxLossCp = MAX_RECOMMENDATION_LOSS_CP) {
  const ranked = Array.isArray(candidates) ? candidates : [];
  if (!ranked.length) return [];
  // The checked post-move Stockfish ranking defines the best displayed result.
  const best = ranked[0];
  const bestScore = best?.comparisonScore;
  const bestEvaluation = best?.afterMoveEvaluation;
  const bestDepth = Number(bestEvaluation?.depth ?? best?.depth);
  const limit = Number(maxLossCp);
  if (!bestScore || bestScore.bound != null || !Number.isFinite(bestDepth) || !Number.isFinite(limit) || limit < 0) return [best];

  const eligible = [];
  for (const candidate of ranked) {
    if (candidate === best) { eligible.push(candidate); continue; }
    const score = candidate?.comparisonScore;
    const evaluation = candidate?.afterMoveEvaluation;
    if (!score || !evaluation || Number(evaluation.depth ?? candidate.depth) !== bestDepth ||
        (evaluation.moverColor && evaluation.moverColor !== moverColor)) continue;
    // A bound is not an exact score and cannot establish a 50 cp margin.
    if (score.bound != null) continue;
    const exactCpPair = bestScore.cp != null && score.cp != null && bestScore.mate == null && score.mate == null &&
      !bestScore.terminal && !score.terminal && bestEvaluation?.line?.bound == null && evaluation?.line?.bound == null;
    if (exactCpPair) {
      const bestWhiteCp = moverColor === "w" ? Number(bestScore.cp) : -Number(bestScore.cp);
      const candidateWhiteCp = moverColor === "w" ? Number(score.cp) : -Number(score.cp);
      const lossCp = moverColor === "w" ? bestWhiteCp - candidateWhiteCp : candidateWhiteCp - bestWhiteCp;
      if (Number.isFinite(lossCp) && lossCp >= 0 && lossCp <= limit) eligible.push(candidate);
      continue;
    }
    // Mate and terminal results have no centipawn margin. Retain only an
    // objectively equal-or-better categorical result from Stockfish.
    if (compareRootMoverScores(candidate, best) <= 0) eligible.push(candidate);
  }
  return eligible.map((candidate, index) => Object.freeze({ ...candidate, recommendationRank: index + 1 }));
}

/**
 * Serializes root MultiPV searches and post-move child-position searches on one UCI engine.
 * The runner owns the engine while active; no request is issued until the preceding request
 * has called onComplete.
 */
export class ProgressiveAnalysisRunner {
  constructor({ engine, evaluationCache = null, makeSnapshot = null, onStage = () => {}, onFinal = () => {}, onError = () => {}, onTimeout = () => {}, onIncomplete = () => {}, analysisTimeoutMs = ANALYSIS_SEQUENCE_TIMEOUT_MS } = {}) {
    if (!engine || typeof engine.requestAnalysis !== "function") throw new TypeError("A UciEngine instance is required.");
    this.engine = engine;
    this.evaluationCache = evaluationCache || new Map();
    this.makeSnapshot = makeSnapshot;
    this.onStage = onStage;
    this.onFinal = onFinal;
    this.onError = onError;
    this.onTimeout = onTimeout;
    this.onIncomplete = onIncomplete;
    this.analysisTimeoutMs = Math.max(1, Number(analysisTimeoutMs) || ANALYSIS_SEQUENCE_TIMEOUT_MS);
    this.generation = 0;
    this.active = null;
  }

  start({ fen, multipv, depths = ANALYSIS_DEPTH_BOUNDARIES, analysisId, configKey, historyFens = [], isCurrent = () => true } = {}) {
    this.cancel();
    const token = { generation: ++this.generation, fen, analysisId, configKey, historyFens: [...historyFens], isCurrent, cancelled: false, lastPublished: null };
    const stageDepths = Array.isArray(depths) ? [...depths] : [...ANALYSIS_DEPTH_BOUNDARIES];
    if (!stageDepths.length || stageDepths.some((depth, index) => !Number.isInteger(depth) || depth < 1 ||
        (index > 0 && depth <= stageDepths[index - 1]))) {
      this.active = token;
      this.fail(token, "Invalid Stockfish depth boundaries.");
      return token.generation;
    }
    token.depths = stageDepths;
    token.targetDepth = stageDepths.at(-1);
    this.active = token;
    token.sequenceTimer = setTimeout(() => this.expireSequence(token), this.analysisTimeoutMs);
    token.sequenceTimer?.unref?.();
    let game;
    try { game = new Chess(fen); } catch (error) {
      this.fail(token, error?.message || "Invalid root FEN.");
      return token.generation;
    }
    token.fen = game.fen();
    token.positionId = canonicalPositionId(token.fen);
    const requestedPvs = Math.max(1, Math.floor(Number(multipv) || ANALYSIS_RECOMMENDATION_COUNT));
    token.expectedPvs = Math.min(ANALYSIS_RECOMMENDATION_COUNT, requestedPvs, game.moves().length || 1);
    token.stageIndex = 0;
    this.runRootStage(token);
    return token.generation;
  }

  cancel() {
    const token = this.active;
    if (!token) return false;
    token.cancelled = true;
    this.clearSequenceDeadline(token);
    this.active = null;
    this.generation += 1;
    this.engine.stop?.();
    return true;
  }

  clearSequenceDeadline(token) {
    if (!token) return;
    clearTimeout(token.sequenceTimer);
    token.sequenceTimer = null;
  }

  expireSequence(token) {
    if (!this.isLive(token)) return;
    const previous = token.lastPublished;
    token.cancelled = true;
    this.active = null;
    this.generation += 1;
    this.clearSequenceDeadline(token);
    this.engine.stop?.();
    this.onTimeout("Достигнут общий предел времени последовательности Stockfish-поисков.", {
      phase: "sequence", depth: previous?.objectiveDepth || 0, previous
    });
  }

  isLive(token) {
    if (!token || token.cancelled || this.active !== token) return false;
    let current = false;
    try { current = token.isCurrent() !== false; } catch { current = false; }
    if (!current) {
      token.cancelled = true;
      this.active = null;
      this.clearSequenceDeadline(token);
      this.generation += 1;
      this.engine.stop?.();
      return false;
    }
    return true;
  }

  fail(token, message) {
    if (!this.isLive(token)) return;
    this.clearSequenceDeadline(token);
    this.active = null;
    this.engine.stop?.();
    this.onError(message);
  }

  runRootStage(token) {
    if (!this.isLive(token)) return;
    const depth = token.depths[token.stageIndex];
    this.engine.requestAnalysis({
      fen: token.fen,
      multipv: token.expectedPvs,
      depth,
      onComplete: (lines, details = {}) => {
        if (!this.isLive(token)) return;
        if (details.partial || !validSnapshot(lines, token.expectedPvs, token.fen, depth)) {
          const final = token.stageIndex === token.depths.length - 1;
          this.onIncomplete({ depth, final, previous: token.lastPublished, analysisId: token.analysisId });
          if (final) { this.active = null; this.clearSequenceDeadline(token); }
          else {
            token.stageIndex += 1;
            this.runRootStage(token);
          }
          return;
        }
        this.prepareStage(token, depth, lines, token.stageIndex === token.depths.length - 1);
      },
      onError: (message) => this.fail(token, message || "Stockfish root search failed."),
      onTimeout: (message) => {
        if (!this.isLive(token)) return;
        this.active = null;
        this.clearSequenceDeadline(token);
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
        rootCandidates: rootLines,
        objectiveBest: rootLines[0] || null
      };
    } catch (error) {
      this.fail(token, error?.message || `Could not build the analysis projection at depth ${depth}.`);
      return;
    }
    if (!projected || !Array.isArray(projected.rootCandidates)) {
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
      candidates: projected.rootCandidates.map((line) => {
        const source = rootByIdentity.get(identity(line));
        return source ? { ...source, afterMoveEvaluation: null, afterMoveStatus: "pending" } : null;
      }).filter(Boolean)
    };
    const byIdentity = new Map(rootSnapshot.candidates.map((line) => [identity(line), line]));
    const candidates = rootSnapshot.candidates.filter(Boolean)
      .map((line) => byIdentity.get(identity(line))).filter(Boolean);
    const uniqueUci = new Set();
    const queue = [];
    for (const candidate of candidates) {
      if (uniqueUci.has(candidate.uci)) continue;
      uniqueUci.add(candidate.uci);
      queue.push(candidate);
    }
    const finish = () => {
      if (!this.isLive(token)) return;
      const ranked = rankEvaluatedCandidates(rootSnapshot.candidates);
      const moverColor = new Chess(token.fen).turn();
      const eligibleCandidates = filterCandidatesByEvaluationLoss(ranked.rankedCandidates, moverColor);
      const rankedById = new Map(ranked.rankedCandidates.map((line) => [identity(line), line]));
      const eligibleRankById = new Map(eligibleCandidates.map((line, index) => [identity(line), index + 1]));
      const candidatesWithScores = rootSnapshot.candidates.map((line) => {
        const evaluated = rankedById.get(identity(line));
        if (!evaluated) return Object.freeze(line);
        const recommendationRank = eligibleRankById.get(identity(line));
        if (recommendationRank != null) return Object.freeze({ ...evaluated, recommendationRank });
        const { recommendationRank: _filteredRank, ...excluded } = evaluated;
        return Object.freeze(excluded);
      });
      const byId = new Map(candidatesWithScores.map((line) => [identity(line), line]));
      const rankedCandidates = eligibleCandidates.map((line) => byId.get(identity(line))).filter(Boolean);
      const { rootCandidates: _projectionRootCandidates,
        rankedCandidates: _projectionRankedCandidates, ...projectionMetadata } = projected;
      const snapshot = Object.freeze({
        ...projectionMetadata,
        source: "stockfish",
        fen: token.fen,
        positionId: token.positionId,
        analysisId: token.analysisId,
        configKey: token.configKey,
        objectiveDepth: depth,
        objectiveBest: candidatesWithScores.find((line) => line.multipv === 1) || null,
        rootCandidates: Object.freeze(candidatesWithScores),
        rankedCandidates: Object.freeze(rankedCandidates),
        rankingBasis: "post-move-stockfish",
        rankingComplete: queue.length === rootSnapshot.candidates.length && ranked.rankedCandidates.length === rootSnapshot.candidates.length,
        rankingComparable: ranked.comparable,
        rankingCount: rankedCandidates.length,
        rankingPoolSize: rootSnapshot.candidates.length
      });
      const payload = Object.freeze({ snapshot, depth, final, rootLines: Object.freeze(rootLines.slice()), analysisId: token.analysisId, configKey: token.configKey });
      const rankingComplete = snapshot.rankingComplete && snapshot.rankingComparable;
      if (final) {
        this.active = null;
        if (rankingComplete) {
          const previous = token.lastPublished;
          token.lastPublished = snapshot;
          this.clearSequenceDeadline(token);
          this.onStage(payload);
          this.onFinal(Object.freeze({ ...payload, complete: true, previous }));
        } else {
          this.clearSequenceDeadline(token);
          this.onIncomplete({ phase: "ranking", depth, final: true, rankingComplete: snapshot.rankingComplete,
            rankingComparable: snapshot.rankingComparable, previous: token.lastPublished, analysisId: token.analysisId });
          this.onFinal(Object.freeze({ ...payload, complete: false, previous: token.lastPublished }));
        }
      } else {
        if (rankingComplete) {
          token.lastPublished = snapshot;
          this.onStage(payload);
        } else {
          this.onIncomplete({ phase: "ranking", depth, final: false, rankingComplete: snapshot.rankingComplete,
            rankingComparable: snapshot.rankingComparable, previous: token.lastPublished, analysisId: token.analysisId });
        }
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
      const terminalHistoryFens = [...token.historyFens, token.fen];
      const terminalOutcome = getTerminalPositionOutcome(resultingFen, terminalHistoryFens);
      if (terminalOutcome) {
        const moverColor = new Chess(token.fen).turn();
        candidate.afterMoveEvaluation = this.childEvaluation(token, rootLines, candidate, resultingFen,
          resultingPositionId, depth, null, terminalOutcome, moverColor, terminalHistoryFens);
        candidate.afterMoveStatus = "ready";
        runNextChild();
        return;
      }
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

  childEvaluation(token, rootLines, candidate, resultingFen, resultingPositionId, depth, line, terminalOutcome = null, moverColor = null, terminalHistoryFens = []) {
    moverColor ||= new Chess(token.fen).turn();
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
      line,
      terminalOutcome: terminalOutcome ? Object.freeze({ ...terminalOutcome }) : null,
      terminalHistoryFens: terminalOutcome ? Object.freeze([...terminalHistoryFens]) : null,
      moverColor
    });
  }
}
