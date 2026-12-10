import { Chess } from "chess.js";
import {
  canonicalPositionId,
  isCompleteMultiPvSnapshot,
  isOrderedMultiPvPrefix,
  isValidStockfishLine,
  positionAfterUci
} from "./core.js";

export const ANALYSIS_DEPTH_BOUNDARIES = Object.freeze([3, 6, 9, 12, 15]);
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

function normalizeSelection(selection, rootLines, baseSnapshot) {
  const byIdentity = new Map(rootLines.map((line) => [identity(line), line]));
  const resolve = (line) => {
    if (!line) return null;
    return byIdentity.get(identity(line)) || null;
  };
  let roles;
  if (Array.isArray(selection)) {
    roles = { best: resolve(selection[0]), second: resolve(selection[1]), creative: resolve(selection[2]) };
  } else if (selection && typeof selection === "object") {
    roles = { best: resolve(selection.best), second: resolve(selection.second), creative: resolve(selection.creative) };
  } else {
    roles = {
      best: resolve(baseSnapshot?.best) || rootLines[0] || null,
      second: resolve(baseSnapshot?.second) || rootLines[1] || null,
      creative: resolve(baseSnapshot?.creative) || rootLines[2] || null
    };
  }
  const seenUci = new Set();
  for (const role of ["best", "second", "creative"]) {
    const line = roles[role];
    if (!line) continue;
    if (seenUci.has(line.uci)) roles[role] = null;
    else seenUci.add(line.uci);
  }
  return roles;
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
    const selected = normalizeSelection(this.selectCandidates(projected), rootLines, projected);
    const selectedKeys = [...new Set([selected.best, selected.second, selected.creative].filter(Boolean).map(identity))];
    const candidates = selectedKeys.map((key) => byIdentity.get(key)).filter(Boolean);
    const uniqueUci = new Set();
    const queue = [];
    for (const candidate of candidates) {
      if (uniqueUci.has(candidate.uci)) continue;
      uniqueUci.add(candidate.uci);
      queue.push(candidate);
    }
    const selectedMap = {
      best: selected.best ? byIdentity.get(identity(selected.best)) || null : null,
      second: selected.second ? byIdentity.get(identity(selected.second)) || null : null,
      creative: selected.creative ? byIdentity.get(identity(selected.creative)) || null : null
    };
    const finish = () => {
      if (!this.isLive(token)) return;
      const byId = new Map(rootSnapshot.candidates.map((line) => [identity(line), line]));
      const snapshot = Object.freeze({
        ...rootSnapshot,
        candidates: Object.freeze(rootSnapshot.candidates.map((line) => Object.freeze(line))),
        best: selectedMap.best ? byId.get(identity(selectedMap.best)) || null : null,
        second: selectedMap.second ? byId.get(identity(selectedMap.second)) || null : null,
        creative: selectedMap.creative ? byId.get(identity(selectedMap.creative)) || null : null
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
